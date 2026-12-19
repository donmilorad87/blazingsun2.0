<?php

declare(strict_types=1);

use BlazingSun\Api\Account\AccountMails;
use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Auth\NativeSession;
use BlazingSun\Api\Config\Config;
use BlazingSun\Api\Database\Connection;
use BlazingSun\Api\Gdpr\GdprPage;
use BlazingSun\Api\Mail\NoMailer;
use BlazingSun\Api\Models\GdprSettingsStore;
use BlazingSun\Api\Models\LoginFailures;
use BlazingSun\Api\Models\Profiles;
use BlazingSun\Api\Models\Users;
use BlazingSun\Api\Models\ContentRepository;
use BlazingSun\Api\Page\Assets;
use BlazingSun\Api\Page\PageCache;
use BlazingSun\Api\Page\PageController;
use BlazingSun\Api\Page\PageRenderer;
use BlazingSun\Api\Releases\GithubReleases;
use BlazingSun\Api\View\Templates;

// Front controller for the public pages: / and /{iso2}/ (and chat/, video-chat/ under them) are rewritten here (root .htaccess, nginx, php -S router).
// Deployed: public_html/api/page.php, so the built site is one level up. In the repo: server/public/page.php.
$root = is_dir(__DIR__ . '/src') ? __DIR__ : dirname(__DIR__);

// The slot machine and the roulette are documents of their own (templates/space), without the site around them: no
// header, footer, sky or site bundle, only the game's stylesheet and script. The API's page controller renders them.
$path = (string) parse_url(is_string($_SERVER['REQUEST_URI'] ?? null) ? $_SERVER['REQUEST_URI'] : '/', PHP_URL_PATH);
if (preg_match('~^/(?:[a-z]{2}/)?games/(slot|roulette-room|roulette(?:/(?:american|french|triple-zero|mini|admin))?)(/?)$~', $path, $game) === 1) {
    if ($game[2] === '') {
        // The game's links back (../) count on the closing slash.
        header("Location: $path/", true, 301);
        return;
    }
    $_SERVER['REQUEST_URI'] = '/api/space/page/' . ($game[1] === 'slot' ? 'slot-machine' : $game[1]);
    require __DIR__ . '/index.php';
    return;
}
// The settings were at /profile/: old links and bookmarks lead to the new address.
if (preg_match('~^(/(?:[a-z]{2}/)?)profile/?$~', $path, $old) === 1) {
    header("Location: {$old[1]}settings/", true, 301);
    return;
}

require $root . '/src/autoload.php';

$send = static function (int $status, array $headers, string $body): void {
    http_response_code($status);
    foreach ($headers as $name => $value) {
        header("$name: $value");
    }
    echo $body;
};

try {
    $config = Config::fromFile(getenv('BLAZINGSUN_API_CONFIG') ?: $root . '/config/config.php');
    $dist = $config->path('dist', dirname($root));
    $controller = new PageController(
        static fn () => (new ContentRepository(new Connection($config)))->snapshot(),
        static fn (string $entry) => Assets::load($dist . '/asset-manifest.json', $config->path('hot', $root . '/storage/hot'), $entry),
        new PageCache($config->path('cache', $root . '/storage/cache')),
        // The cookie banner and the blocking of what needs consent (GDPR); its settings are read only to render a page.
        new PageRenderer(new Templates($root . '/templates', $config->path('cache', $root . '/storage/cache') . '/twig'), new GdprPage(static fn (): array => (new GdprSettingsStore(new Connection($config)))->settings(), $config->siteUrl())),
        $config->siteUrl(),
        (int) gmdate('Y'),
        // An account's CV (/cv/{username}/): the account, its profile and its own content.
        static function (string $username) use ($config): ?array {
            $connection = new Connection($config);
            $user = (new Users($connection))->byUsername($username);

            return $user === null || !$user['active'] ? null : [
                'user' => $user,
                'profile' => (new Profiles($connection))->of($user['id']),
                'content' => (new ContentRepository($connection, $user['id']))->snapshot(),
            ];
        },
        // Remote Control's releases on GitHub, kept next to the cached pages for 15 minutes.
        static fn (): array => (new GithubReleases(GithubReleases::send(...), $config->path('cache', $root . '/storage/cache') . '/releases-remote-control.json', time(...)))->all(),
    );
    // The logged-in account (same session and idle check as the API, routes/api.php): its name is rendered into the
    // header. Only when the browser sent the account cookie, so visitors cost no session or database work.
    $account = null;
    if (isset($_COOKIE['blazing_account'])) {
        $connection = new Connection($config);
        $secure = ($_SERVER['HTTPS'] ?? '') === 'on' || strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
        $accounts = new Accounts(
            new Users($connection),
            new NativeSession($secure, 'blazing_account', '/', '/api'),
            new LoginFailures($connection),
            new AccountMails(new NoMailer(), new Templates($root . '/templates'), $config->siteUrl()),
            static fn (): int => time(),
        );
        $account = $accounts->current()['username'] ?? null;
    }
    $uri = $_SERVER['REQUEST_URI'] ?? '/';
    // The browser's PageRouter asks for the page as JSON (an in-page visit) with this header.
    $response = $controller->handle((string) (parse_url(is_string($uri) ? $uri : '/', PHP_URL_PATH) ?: '/'), ($_SERVER['HTTP_X_BLAZING_VISIT'] ?? '') === 'true', $account);
    $send($response['status'], $response['headers'], $response['body']);
} catch (Throwable $error) {
    error_log(sprintf('[page] %s in %s:%d', $error->getMessage(), $error->getFile(), $error->getLine()));
    $send(503, ['Content-Type' => 'text/plain; charset=utf-8', 'Retry-After' => '60'], "Service temporarily unavailable.\n");
}
