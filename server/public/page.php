<?php

declare(strict_types=1);

use BlazingSun\Api\Account\AccountMails;
use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Auth\NativeSession;
use BlazingSun\Api\Config\Config;
use BlazingSun\Api\Database\Connection;
use BlazingSun\Api\Mail\NoMailer;
use BlazingSun\Api\Models\LoginFailures;
use BlazingSun\Api\Models\Users;
use BlazingSun\Api\Models\ContentRepository;
use BlazingSun\Api\Page\Assets;
use BlazingSun\Api\Page\PageCache;
use BlazingSun\Api\Page\PageController;
use BlazingSun\Api\Page\PageRenderer;
use BlazingSun\Api\View\Templates;

// Front controller for the public pages: / and /{iso2}/ (and chat/, video-chat/ under them) are rewritten here (root .htaccess, nginx, php -S router).
// Deployed: public_html/api/page.php, so the built site is one level up. In the repo: server/public/page.php.
$root = is_dir(__DIR__ . '/src') ? __DIR__ : dirname(__DIR__);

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
        new PageRenderer(new Templates($root . '/templates', $config->path('cache', $root . '/storage/cache') . '/twig')),
        $config->siteUrl(),
        (int) gmdate('Y'),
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
